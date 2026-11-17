'use client';

import React, { useState, useEffect } from 'react';
import { useP2P } from '@/context/P2PContext';
import { ShieldCheck, Lock, Wallet, Menu, X, FileText, ChevronDown, Sun, Moon, HelpCircle } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { formatRupees } from '@/lib/utils';
import { NotificationCenter } from './NotificationCenter';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  openKyc: () => void;
  openStatement: () => void;
  openGrievance?: () => void;
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
  effectiveRole: string;
  onSelectRole: (role: 'LENDER' | 'BORROWER' | 'ADMIN' | 'PUBLIC') => void;
}

export function Header({
  activeTab,
  setActiveTab,
  openKyc,
  openStatement,
  openGrievance,
  isSidebarOpen,
  toggleSidebar,
  effectiveRole,
  onSelectRole,
}: HeaderProps) {
  const { user, wallet, lockSession } = useP2P();
  const [isDarkTheme, setIsDarkTheme] = useState(false);

  useEffect(() => {
    setIsDarkTheme(document.documentElement.classList.contains('dark'));
  }, []);

  const toggleTheme = () => {
    const nextIsDark = !isDarkTheme;
    setIsDarkTheme(nextIsDark);
    if (nextIsDark) {
      document.documentElement.classList.add('dark');
      try { localStorage.setItem('ldc-theme', 'dark'); } catch (_) {}
    } else {
      document.documentElement.classList.remove('dark');
      try { localStorage.setItem('ldc-theme', 'light'); } catch (_) {}
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Left: Mobile Menu Toggle & Brand Logo */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={isSidebarOpen ? 'Close sidebar navigation' : 'Open sidebar navigation'}
              className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            {/* Institutional Brand Mark */}
            <div
              className="flex items-center gap-2.5 cursor-pointer"
              onClick={() => {
                if (effectiveRole === 'PUBLIC') setActiveTab('public_overview');
                else if (effectiveRole === 'BORROWER') setActiveTab('borrower_overview');
                else if (effectiveRole === 'LENDER') setActiveTab('dashboard');
                else setActiveTab('operations');
              }}
            >
              <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 flex items-center justify-center font-bold text-sm tracking-tighter">
                LDC
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-base text-slate-900 dark:text-slate-100 tracking-tight">
                    LenDen<span className="text-brand-600 dark:text-brand-400">Club</span>
                  </span>
                  <Badge variant="warning" size="sm" dot>
                    Sandbox
                  </Badge>
                </div>
                <p className="hidden sm:block text-[10px] font-medium text-slate-500 dark:text-slate-400 leading-tight">
                  Model A P2P Marketplace • RBI Master Direction 2025
                </p>
              </div>
            </div>
          </div>

          {/* Center: Sandbox Persona Switcher */}
          <div className="hidden lg:flex items-center bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 px-2 uppercase tracking-wider">
              Persona:
            </span>
            <button
              type="button"
              onClick={() => onSelectRole('PUBLIC')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                effectiveRole === 'PUBLIC'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Public
            </button>
            <button
              type="button"
              onClick={() => onSelectRole('LENDER')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                effectiveRole === 'LENDER'
                  ? 'bg-white dark:bg-slate-700 text-brand-700 dark:text-brand-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Lender
            </button>
            <button
              type="button"
              onClick={() => onSelectRole('BORROWER')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                effectiveRole === 'BORROWER'
                  ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Borrower
            </button>
            <button
              type="button"
              onClick={() => onSelectRole('ADMIN')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all ${
                effectiveRole === 'ADMIN'
                  ? 'bg-white dark:bg-slate-700 text-purple-700 dark:text-purple-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Operations & Compliance
            </button>
          </div>

          {/* Center-Right (Mobile & Tablet): Compact Persona Switcher */}
          <div className="flex lg:hidden items-center">
            <select
              aria-label="Select Sandbox Persona"
              value={effectiveRole}
              onChange={(e) => onSelectRole(e.target.value as any)}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500 cursor-pointer shadow-xs"
            >
              <option value="PUBLIC">👤 Public Portal</option>
              <option value="LENDER">💼 Retail Lender</option>
              <option value="BORROWER">📋 Retail Borrower</option>
              <option value="ADMIN">🛡️ Operations & Compliance</option>
            </select>
          </div>

          {/* Right Actions: Escrow Float, Notifications, KYC, Statement, Help, Lock */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Unallocated Escrow Float (for Lenders) */}
            {wallet && effectiveRole === 'LENDER' && (
              <div
                onClick={() => setActiveTab('dashboard')}
                className="cursor-pointer hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 transition-colors border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
                title="Unallocated Escrow 1 Float Balance (Held at ICICI Trustee)"
              >
                <Wallet className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />
                <span className="font-mono tabular-nums">₹{formatRupees(wallet.balance, false)}</span>
              </div>
            )}

            {/* In-App Notification Center */}
            <NotificationCenter onNavigateTab={setActiveTab} effectiveRole={effectiveRole} />

            {/* KYC Details Button */}
            <button
              type="button"
              onClick={openKyc}
              aria-label="View KYC and Regulatory Registration details"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              title="KYC & Regulatory Verification"
            >
              <ShieldCheck className="w-4 h-4" />
              {user?.panVerified && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
              )}
            </button>

            {/* Support / Grievance Redressal Button */}
            {openGrievance && (
              <button
                type="button"
                onClick={openGrievance}
                aria-label="Open Customer Grievance & Support Portal"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                title="RBI Customer Grievance Redressal (Paragraphs 51–53)"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            )}

            {/* Statement Button */}
            <button
              type="button"
              onClick={openStatement}
              aria-label="View Escrow Account Statement"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-slate-700 dark:text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Statement</span>
            </button>

            {/* Theme Toggle Button (Light by Default) */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDarkTheme ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              title={isDarkTheme ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            >
              {isDarkTheme ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-slate-600 dark:text-slate-400" />}
            </button>

            {/* Session Lock Button */}
            <button
              type="button"
              onClick={lockSession}
              aria-label="Lock Session (Default PIN 1234)"
              className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              title="Lock Session"
            >
              <Lock className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
