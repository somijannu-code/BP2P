'use client';

import React, { useState } from 'react';
import { useP2P } from '@/context/P2PContext';
import { CreditCard, FileText, CheckCircle2, ShieldCheck, ArrowRight, Clock, AlertCircle } from 'lucide-react';
import confetti from 'canvas-confetti';

interface BorrowerDashboardProps {
  onNavigateTab: (tab: string) => void;
}

export default function BorrowerDashboard({ onNavigateTab }: BorrowerDashboardProps) {
  const { user, applyLoan, marketplaceLoans } = useP2P();

  // Find user's active or funding loans
  const myLoan = marketplaceLoans.find((l) => l.borrowerId === user?.borrowerId || l.borrowerName === user?.name);

  const [loanAmount, setLoanAmount] = useState(150000);
  const [tenureMonths, setTenureMonths] = useState(12);
  const [purpose, setPurpose] = useState('Medical & Health Emergency');
  const [submitting, setSubmitting] = useState(false);

  // EMI calculation
  const interestRate = 13.5;
  const r = (interestRate / 12) / 100;
  const calculatedEmi = (loanAmount * r * Math.pow(1 + r, tenureMonths)) / (Math.pow(1 + r, tenureMonths) - 1);
  const totalPayable = calculatedEmi * tenureMonths;
  const totalInterest = totalPayable - loanAmount;

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const ok = await applyLoan(purpose, loanAmount, tenureMonths);
    if (ok) {
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
    }
    setSubmitting(false);
  };

  return (
    <div className="space-y-6">
      {/* Borrower Welcome Banner */}
      <div className="bg-gradient-to-r from-blue-900 via-indigo-950 to-slate-900 text-white p-6 rounded-3xl border border-blue-800 shadow-xl relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-400">Borrower Portal (Sandbox Testbed)</span>
            <span className="text-slate-500">•</span>
            <span className="text-xs text-slate-300">Borrower ID: {user?.borrowerId}</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">Welcome, {user?.name}</h1>
          <p className="text-xs text-slate-300 mt-1 max-w-xl">
            Submit loan applications subject to automated underwriting rules, credit risk assessment, and maker-checker operational review under RBI digital lending directions.
          </p>
        </div>
      </div>

      {/* Credit & Eligibility Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* CIBIL Score Card */}
        <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Simulated Bureau Score</span>
            <ShieldCheck className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="text-3xl font-black text-slate-900 dark:text-white">{user?.cibilScore}</div>
          <div className="mt-2 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400">
              Grade {user?.cibilGrade} • Sandbox Profile
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3">Underwriting eligibility based on FOIR & income checks</p>
        </div>

        {/* eNACH Auto-Debit Status */}
        <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">eNACH Mandate Status</span>
            <CheckCircle2 className="w-5 h-5 text-brand-500" />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white mt-1">Sandbox Mandate</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Bank: {user?.bankAccount ? `•••• •••• ${user.bankAccount.slice(-4)}` : '•••• 1098'} ({user?.bankIfsc || 'ICIC0000011'})
          </p>
          <div className="mt-4">
            <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950 px-2.5 py-1 rounded-md">
              NPCI eNACH Simulator
            </span>
          </div>
        </div>

        {/* Active Loan Status */}
        <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Current Loan Status (Sandbox)</span>
            <Clock className="w-5 h-5 text-blue-500" />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
            {myLoan ? `₹${myLoan.loanAmount.toLocaleString('en-IN')}` : 'No Active Loan'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {myLoan ? `Status: ${myLoan.status} (${myLoan.fundedPercent}% funded)` : 'Apply below to begin underwriting'}
          </p>
          <div className="mt-4">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-md">
              Monthly EMI: {myLoan ? `₹${myLoan.monthlyEmi.toLocaleString('en-IN')}` : '₹0'}
            </span>
          </div>
        </div>
      </div>

      {/* Loan Application Wizard & Calculator */}
      <div className="bg-white dark:bg-navy-900 p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
        <div>
          <h3 className="text-xl font-black text-slate-900 dark:text-white mb-1">
            Apply For a P2P Personal / Business Loan
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Submit your loan application for eligibility assessment and underwriting. Applications are subject to verification, applicable reviews, approval and completion of required documentation. Marketplace publication and funding are not guaranteed.
          </p>
        </div>

        {/* Transparent 10-Stage Journey Indicator */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
            Transparent Borrower Underwriting & Marketplace Journey
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="flex items-center gap-1 font-semibold text-brand-600 dark:text-brand-400">
              <span className="w-4 h-4 rounded-full bg-brand-500/20 text-brand-500 flex items-center justify-center text-[9px] font-black">1</span>
              Application
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">2</span>
              Eligibility
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">3</span>
              Underwriting
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">4</span>
              KYC Checks
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">5</span>
              Ops Review
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">6</span>
              Loan Decision
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">7</span>
              KFS Disclosure
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">8</span>
              Listing Approval
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">9</span>
              Lender Consent
            </span>
            <span className="flex items-center gap-1">
              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 flex items-center justify-center text-[9px]">10</span>
              Disbursement
            </span>
          </div>
        </div>

        <form onSubmit={handleApply} className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            {/* Purpose */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Loan Purpose
              </label>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option>Medical & Health Emergency</option>
                <option>Business Working Capital Expansion</option>
                <option>Commercial Vehicle / Two Wheeler</option>
                <option>Home Renovation & Solar Installation</option>
                <option>Higher Education & Certification</option>
                <option>Debt Consolidation</option>
              </select>
            </div>

            {/* Loan Amount Slider */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Required Loan Amount
                </label>
                <div className="text-2xl font-black text-slate-900 dark:text-white">
                  ₹{loanAmount.toLocaleString('en-IN')}
                </div>
              </div>

              <input
                type="range"
                min="10000"
                max="500000"
                step="5000"
                value={loanAmount}
                onChange={(e) => setLoanAmount(Number(e.target.value))}
                className="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-600"
              />

              <div className="flex justify-between text-[11px] font-semibold text-slate-400 mt-2">
                <span>Min: ₹10,000</span>
                <span>₹1,50,000</span>
                <span>₹3,00,000</span>
                <span>Max: ₹5,00,000</span>
              </div>
            </div>

            {/* Tenure Selector */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-2">
                Loan Tenure (Months)
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[6, 12, 18, 24].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTenureMonths(t)}
                    className={`py-3 rounded-2xl text-xs font-extrabold transition-all border ${
                      tenureMonths === t
                        ? 'bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 border-blue-500 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t} Months
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* EMI & Repayment Summary */}
          <div className="bg-slate-50 dark:bg-navy-950 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Loan Estimate</span>
              <div className="my-5 space-y-3 text-xs">
                <div className="flex justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">Monthly EMI:</span>
                  <strong className="text-lg font-black text-blue-600 dark:text-blue-400">
                    ₹{Math.round(calculatedEmi).toLocaleString('en-IN')}
                  </strong>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">Interest Rate:</span>
                  <strong className="font-bold">{interestRate}% p.a. (Reducing)</strong>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">Total Interest:</span>
                  <strong className="font-bold">₹{Math.round(totalInterest).toLocaleString('en-IN')}</strong>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-slate-700 dark:text-slate-300 font-bold">Total Repayable:</span>
                  <strong className="font-black text-slate-900 dark:text-white">₹{Math.round(totalPayable).toLocaleString('en-IN')}</strong>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-extrabold text-xs shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition-all active:scale-95"
            >
              {submitting ? 'Submitting Application...' : 'Submit & List on Marketplace'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
