'use client';

import React from 'react';
import { useP2P } from '@/context/P2PContext';
import { ShieldCheck, Lock, ArrowLeftRight, Wallet, User, CheckCircle2 } from 'lucide-react';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  openKyc: () => void;
  openStatement: () => void;
}

export default function Navbar({ activeTab, setActiveTab, openKyc, openStatement }: NavbarProps) {
  const { user, wallet, activeRole, switchUserRole, lockSession } = useP2P();

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-navy-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand Logo & Authority Badge */}
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-600 to-brand-400 flex items-center justify-center text-white shadow-md shadow-brand-500/20 font-black text-xl tracking-tighter">
              LDC
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-extrabold text-xl text-slate-900 dark:text-white tracking-tight">LenDen<span className="text-brand-500">Club</span></span>
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-400 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  Sandbox Demo • Pre-Disbursement Lock
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Core Banking Engine: <span className="text-brand-600 dark:text-brand-400 font-semibold">Apache Fineract 1.10</span>
              </p>
            </div>
          </div>

          {/* Navigation Tabs based on Role */}
          <nav className="hidden md:flex items-center space-x-1">
            {activeRole === 'LENDER' ? (
              <>
                <button
                  onClick={() => setActiveTab('lender_onboarding')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'lender_onboarding'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Lender KYC / Onboarding
                </button>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'dashboard'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Dashboard
                </button>
                <button
                  onClick={() => setActiveTab('marketplace')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'marketplace'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Manual P2P Marketplace
                </button>
                <button
                  onClick={() => setActiveTab('servicing')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'servicing'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Servicing & Returns
                </button>
                <button
                  onClick={() => setActiveTab('wallet')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'wallet'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Escrow Balance
                </button>
              </>
            ) : activeRole === 'BORROWER' ? (
              <>
                <button
                  onClick={() => setActiveTab('borrower_onboarding')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'borrower_onboarding'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  KYC & Identity Verification
                </button>
                <button
                  onClick={() => setActiveTab('borrower_overview')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'borrower_overview'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Borrower Home
                </button>
                <button
                  onClick={() => setActiveTab('apply_loan')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'apply_loan'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Apply For Loan (Wizard)
                </button>
                <button
                  onClick={() => setActiveTab('repayments')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'repayments'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Repayments & Servicing
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setActiveTab('operations')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'operations' || activeTab === 'servicing_ops'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Operations Landing (Servicing)
                </button>
                <button
                  onClick={() => setActiveTab('origination')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'origination'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Origination & Review
                </button>
                <button
                  onClick={() => setActiveTab('integrations')}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-all ${
                    activeTab === 'integrations'
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/70 dark:text-brand-400 border border-brand-200 dark:border-brand-800'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  Integrations & Safety
                </button>
              </>
            )}
          </nav>

          {/* Right Actions: Persona Switcher, Escrow Wallet Badge, KYC, Lock */}
          <div className="flex items-center space-x-3">
            {/* Tri-Persona Switcher */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700">
              <button
                onClick={() => switchUserRole('LENDER')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                  activeRole === 'LENDER'
                    ? 'bg-white dark:bg-slate-700 text-brand-600 dark:text-brand-400 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Lender
              </button>
              <button
                onClick={() => switchUserRole('BORROWER')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                  activeRole === 'BORROWER'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Borrower
              </button>
              <button
                onClick={() => switchUserRole('ADMIN')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all ${
                  activeRole === 'ADMIN'
                    ? 'bg-white dark:bg-slate-700 text-purple-600 dark:text-purple-400 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Operations
              </button>
            </div>

            {/* Trustee Escrow Balance Badge */}
            {wallet && activeRole === 'LENDER' && (
              <div
                onClick={() => setActiveTab('dashboard')}
                title="Trustee Escrow 1 Available Balance (ICICI Bank)"
                className="cursor-pointer hidden sm:flex items-center space-x-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 transition-all border border-slate-200 dark:border-slate-700"
              >
                <Wallet className="w-4 h-4 text-brand-500" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  ₹{wallet.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
              </div>
            )}

            {/* KYC & Security Status */}
            <button
              onClick={openKyc}
              className="p-2 rounded-xl text-slate-500 hover:text-brand-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all relative"
              title="KYC & RBI Regulatory Details"
            >
              <ShieldCheck className="w-5 h-5" />
              {user?.panVerified && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500"></span>
              )}
            </button>

            {/* Statement button */}
            <button
              onClick={openStatement}
              className="hidden lg:inline-flex items-center text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all text-slate-700 dark:text-slate-300"
            >
              Statement
            </button>

            {/* Lock Session Button */}
            <button
              onClick={lockSession}
              className="p-2 rounded-xl text-slate-500 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
              title="Lock Session (Default PIN: 1234)"
            >
              <Lock className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
