'use client';

import React, { useState } from 'react';
import { useP2P } from '@/context/P2PContext';
import { Zap, ShieldCheck, PieChart, Layers, CheckCircle2, ArrowRight } from 'lucide-react';
import confetti from 'canvas-confetti';

export default function FmppView() {
  const { wallet, investFmpp, fmppInvestments } = useP2P();

  const plans = [
    { tenure: 6, irr: 11.5, badge: 'Short Term', color: 'from-blue-600 to-indigo-600' },
    { tenure: 12, irr: 12.8, badge: 'Most Popular', color: 'from-brand-600 to-emerald-600' },
    { tenure: 24, irr: 14.1, badge: 'High Growth', color: 'from-purple-600 to-pink-600' },
    { tenure: 36, irr: 15.2, badge: 'Maximum Yield', color: 'from-amber-500 to-orange-600' },
  ];

  const [selectedPlanIndex, setSelectedPlanIndex] = useState(1);
  const [investmentAmount, setInvestmentAmount] = useState(50000);
  const [investing, setInvesting] = useState(false);

  const currentPlan = plans[selectedPlanIndex];

  // Calculations
  const annualInterest = investmentAmount * (currentPlan.irr / 100);
  const totalInterest = annualInterest * (currentPlan.tenure / 12);
  const maturityValue = investmentAmount + totalInterest;
  const monthlyPayout = (investmentAmount / currentPlan.tenure) + (annualInterest / 12);
  const sliceCount = Math.min(Math.floor(investmentAmount / 200), 1000);

  const handleInvest = async () => {
    setInvesting(true);
    const ok = await investFmpp(investmentAmount, currentPlan.tenure, currentPlan.irr);
    if (ok) {
      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    }
    setInvesting(false);
  };

  return (
    <div className="space-y-6">
      {/* Hero Header */}
      <div className="bg-gradient-to-r from-emerald-900 via-brand-900 to-slate-900 text-white p-8 rounded-3xl border border-emerald-800 shadow-xl relative overflow-hidden">
        <div className="relative z-10 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-500/30 mb-3">
            <Zap className="w-3.5 h-3.5 text-amber-300" />
            Institutional Auto-Diversification
          </div>
          <h1 className="text-3xl font-black tracking-tight">Fractional Marginal Peer Pool (FMPP)</h1>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            LenDenClub&apos;s flagship algorithm that distributes your deposit into hundreds of ₹200 micro-loans across prime borrowers. Even if a few individual borrowers delay repayment, your portfolio continues delivering reliable target returns.
          </p>
        </div>
      </div>

      {/* Plan Selection Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {plans.map((p, idx) => (
          <button
            key={p.tenure}
            type="button"
            onClick={() => setSelectedPlanIndex(idx)}
            className={`p-4 rounded-2xl text-left transition-all border relative ${
              selectedPlanIndex === idx
                ? 'bg-white dark:bg-navy-900 border-brand-500 shadow-md ring-2 ring-brand-500/20'
                : 'bg-white/60 dark:bg-navy-900/60 border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 mb-2 inline-block">
              {p.badge}
            </span>
            <div className="text-lg font-black text-slate-900 dark:text-white">{p.tenure} Months</div>
            <div className="text-2xl font-black text-brand-600 dark:text-brand-400 mt-1">{p.irr}% <span className="text-xs text-slate-400 font-bold">IRR</span></div>
          </button>
        ))}
      </div>

      {/* Interactive Calculator & Slicing Visualizer */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Slider & Controls */}
        <div className="lg:col-span-2 bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Investment Amount
              </label>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                ₹{investmentAmount.toLocaleString('en-IN')}
              </div>
            </div>

            <input
              type="range"
              min="500"
              max="1000000"
              step="500"
              value={investmentAmount}
              onChange={(e) => setInvestmentAmount(Number(e.target.value))}
              className="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-brand-500"
            />

            <div className="flex justify-between text-[11px] font-semibold text-slate-400 mt-2">
              <span>Min: ₹500</span>
              <span>₹1 Lakh</span>
              <span>₹5 Lakh</span>
              <span>Max: ₹10 Lakh</span>
            </div>
          </div>

          {/* Quick Amount Buttons */}
          <div className="flex flex-wrap gap-2">
            {[10000, 25000, 50000, 100000, 250000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setInvestmentAmount(amt)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  investmentAmount === amt
                    ? 'bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 border-brand-300 dark:border-brand-800'
                    : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                ₹{(amt / 1000).toFixed(0)}k
              </button>
            ))}
          </div>

          {/* Fractional Micro-Allocation Visualizer */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-brand-500" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">FMPP Fractional Diversification</span>
              </div>
              <span className="text-xs font-extrabold text-brand-600 dark:text-brand-400">
                {sliceCount} Micro-Loans
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
              Your ₹{investmentAmount.toLocaleString('en-IN')} is automatically sliced into {sliceCount} pieces of ₹200 each and matched with pre-vetted institutional borrowers.
            </p>

            <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex">
              <div className="bg-emerald-500 h-full" style={{ width: '45%' }} title="Grade A+ Borrowers (45%)"></div>
              <div className="bg-blue-500 h-full" style={{ width: '35%' }} title="Grade A Borrowers (35%)"></div>
              <div className="bg-amber-500 h-full" style={{ width: '15%' }} title="Grade B Borrowers (15%)"></div>
              <div className="bg-purple-500 h-full" style={{ width: '5%' }} title="Grade C Borrowers (5%)"></div>
            </div>

            <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold mt-2">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500"></span> Grade A+ (45%)</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500"></span> Grade A (35%)</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500"></span> Grade B (15%)</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-purple-500"></span> Grade C (5%)</span>
            </div>
          </div>
        </div>

        {/* Investment Summary & Confirmation Card */}
        <div className="bg-gradient-to-br from-slate-900 to-navy-950 text-white p-6 rounded-3xl border border-slate-800 shadow-xl flex flex-col justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-brand-400">Investment Summary</span>
            <h3 className="text-xl font-black mt-1">FMPP {currentPlan.tenure}M Plan</h3>

            <div className="space-y-4 my-6">
              <div className="flex justify-between items-center text-xs pb-3 border-b border-slate-800">
                <span className="text-slate-400">Target IRR</span>
                <strong className="text-emerald-400 text-sm font-extrabold">{currentPlan.irr}% p.a.</strong>
              </div>
              <div className="flex justify-between items-center text-xs pb-3 border-b border-slate-800">
                <span className="text-slate-400">Est. Monthly Cashflow</span>
                <strong className="text-white text-sm font-extrabold">₹{Math.round(monthlyPayout).toLocaleString('en-IN')}</strong>
              </div>
              <div className="flex justify-between items-center text-xs pb-3 border-b border-slate-800">
                <span className="text-slate-400">Total Interest Earned</span>
                <strong className="text-brand-400 text-sm font-extrabold">₹{Math.round(totalInterest).toLocaleString('en-IN')}</strong>
              </div>
              <div className="flex justify-between items-center text-xs pt-1">
                <span className="text-slate-300 font-bold">Total Maturity Value</span>
                <strong className="text-xl text-white font-black">₹{Math.round(maturityValue).toLocaleString('en-IN')}</strong>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
              <span>Available in Escrow:</span>
              <strong className="text-white">₹{wallet?.balance.toLocaleString('en-IN')}</strong>
            </div>

            <button
              onClick={handleInvest}
              disabled={Boolean(investing || (wallet && wallet.balance < investmentAmount))}
              className="w-full py-4 rounded-2xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-extrabold text-sm shadow-lg shadow-brand-500/25 flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              {investing ? 'Executing Allocation...' : (wallet && wallet.balance < investmentAmount) ? 'Insufficient Escrow Balance' : 'Confirm & Invest in FMPP'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Active FMPP Portfolios */}
      <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-base font-extrabold text-slate-900 dark:text-white mb-4">
          Your Active FMPP Investments ({fmppInvestments.length})
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {fmppInvestments.map((inv) => (
            <div key={inv.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between mb-2">
                <span className="font-mono text-[11px] text-slate-400">{inv.id}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400">
                  {inv.status}
                </span>
              </div>
              <div className="flex justify-between items-baseline mb-3">
                <div className="text-xl font-black text-slate-900 dark:text-white">₹{inv.amount.toLocaleString('en-IN')}</div>
                <div className="text-xs font-extrabold text-brand-600 dark:text-brand-400">{inv.targetIrr}% IRR • {inv.tenureMonths}M</div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                <div>Monthly Payout: <strong className="text-slate-800 dark:text-slate-200">₹{inv.monthlyPayout.toLocaleString('en-IN')}</strong></div>
                <div>Matures: <strong className="text-slate-800 dark:text-slate-200">{inv.maturityDate}</strong></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
