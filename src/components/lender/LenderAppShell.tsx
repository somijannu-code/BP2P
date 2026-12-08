'use client';

// =============================================================================
// Bankscart Lender Portal Application Shell
// Phase 20: Complete Lender Portal Modernization
// Layout: Responsive Sidebar, Sticky Topbar, Breadcrumbs & Mobile Bottom Navigation
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Search,
  CheckSquare,
  Wallet,
  Receipt,
  PieChart,
  FileText,
  FileCheck2,
  FolderLock,
  Coins,
  UserCheck,
  ShieldCheck,
  Bell,
  HelpCircle,
  Settings,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { getLenderCsrfHeaders } from '@/components/lender/LenderComponents';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: string;
}

const INVESTMENT_NAV: NavItem[] = [
  { label: 'Overview', href: '/lender', icon: <LayoutDashboard className="w-4 h-4" /> },
  { label: 'Marketplace', href: '/lender/marketplace', icon: <Search className="w-4 h-4" />, badge: 'Live' },
  { label: 'My Commitments', href: '/lender/commitments', icon: <CheckSquare className="w-4 h-4" /> },
  { label: 'Active Investments', href: '/lender/investments', icon: <Wallet className="w-4 h-4" /> },
  { label: 'Repayments & Cashflow', href: '/lender/repayments', icon: <Receipt className="w-4 h-4" /> },
  { label: 'Portfolio Analytics', href: '/lender/analytics', icon: <PieChart className="w-4 h-4" /> },
  { label: 'Statements & Ledger', href: '/lender/transactions', icon: <FileText className="w-4 h-4" /> },
];

const GOVERNANCE_NAV: NavItem[] = [
  { label: 'Loan Agreements', href: '/lender/agreements', icon: <FileCheck2 className="w-4 h-4" /> },
  { label: 'Document Vault', href: '/lender/documents', icon: <FolderLock className="w-4 h-4" /> },
  { label: 'Investment Limits', href: '/lender/limits', icon: <Coins className="w-4 h-4" />, badge: 'RBI Cap' },
  { label: 'Profile & Net Worth', href: '/lender/profile', icon: <UserCheck className="w-4 h-4" /> },
  { label: 'KYC & Verification', href: '/lender/kyc', icon: <ShieldCheck className="w-4 h-4" /> },
];

const SUPPORT_NAV: NavItem[] = [
  { label: 'Notifications', href: '/lender/notifications', icon: <Bell className="w-4 h-4" /> },
  { label: 'Support & Grievances', href: '/lender/support', icon: <HelpCircle className="w-4 h-4" /> },
  { label: 'Account Settings', href: '/lender/settings', icon: <Settings className="w-4 h-4" /> },
];

export function LenderAppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { ...getLenderCsrfHeaders() },
        credentials: 'same-origin',
      });
    } catch {
      // Proceed to login even if cookie already expired
    } finally {
      setMobileMenuOpen(false);
      router.push('/login');
    }
  };

  useEffect(() => {
    // Fetch unread notification count
    fetch('/api/v1/notifications', { credentials: 'same-origin' })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && typeof data.unreadCount === 'number') {
          setUnreadNotifications(data.unreadCount);
        }
      })
      .catch(() => {});
  }, []);

  const renderNavSection = (items: NavItem[], title: string) => (
    <div className="space-y-1">
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 block mb-2">
        {title}
      </span>
      {items.map((item) => {
        const isActive = pathname === item.href || (item.href !== '/lender' && pathname?.startsWith(item.href));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileMenuOpen(false)}
            className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
              isActive
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {item.icon}
              <span>{item.label}</span>
            </div>
            {item.badge && !isActive && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-sm bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300">
                {item.badge}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F19] flex flex-col antialiased">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <Link href="/lender" className="flex items-center gap-2">
            <BankscartLogo variant="full" size="md" />
            <span className="hidden sm:inline-block text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
              Lender Portal
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden lg:flex items-center gap-1.5 text-xs text-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-md border border-indigo-200/80 dark:border-indigo-900/60 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            Model A — Manual Marketplace & Explicit Selection
          </span>

          <Link
            href="/lender/notifications"
            className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifications > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-600 ring-2 ring-white dark:ring-[#111827]" />
            )}
          </Link>

          <Link
            href="/lender/marketplace"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-xs"
          >
            <Search className="w-3.5 h-3.5" />
            Browse Opportunities
          </Link>
        </div>
      </header>

      {/* Main Container: Sidebar + Content */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#111827]/70 p-4 space-y-6">
          {renderNavSection(INVESTMENT_NAV, 'Investment Journey')}
          {renderNavSection(GOVERNANCE_NAV, 'Governance & Vault')}
          {renderNavSection(SUPPORT_NAV, 'Support & Config')}

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 mt-auto">
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
            </button>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden bg-slate-900/60 backdrop-blur-xs flex">
            <div className="w-72 bg-white dark:bg-[#111827] h-full p-4 flex flex-col space-y-6 overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <BankscartLogo variant="mark" size="sm" />
                  <span className="font-bold text-sm text-slate-900 dark:text-white">Lender Portal</span>
                </div>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {renderNavSection(INVESTMENT_NAV, 'Investment Journey')}
              {renderNavSection(GOVERNANCE_NAV, 'Governance & Vault')}
              {renderNavSection(SUPPORT_NAV, 'Support & Config')}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 mt-auto">
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 overflow-y-auto">
          {children}
        </main>
      </div>

      {/* Institutional Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-[#111827]/50 py-4 px-6 text-center text-xs text-slate-500">
        <p>
          Bankscart Financial Services Private Limited • NBFC-P2P Operating Model A • Pre-Registration Sandbox Environment
        </p>
        <p className="text-[11px] text-slate-400 mt-1">
          P2P investments are uncollateralized and carry credit risk. No assured returns or platform capital guarantees are provided. Bankscart is not yet registered with the RBI as an NBFC-P2P; this is a sandbox preview built to the RBI NBFC-P2P Master Directions 2025.
        </p>
      </footer>
    </div>
  );
}
