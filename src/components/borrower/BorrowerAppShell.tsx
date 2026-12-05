'use client';

// =============================================================================
// Bankscart Borrower Portal Application Shell
// Phase 19: Complete Borrower Portal Modernization
// Layout: Responsive Sidebar, Sticky Topbar, Breadcrumbs & Mobile Bottom Navigation
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  FilePlus,
  Files,
  Award,
  FileCheck2,
  Wallet,
  Receipt,
  UserCheck,
  CheckCircle,
  FolderLock,
  Bell,
  HelpCircle,
  Settings,
  Menu,
  X,
  ShieldCheck,
  ChevronRight,
  LogOut,
  ExternalLink,
} from 'lucide-react';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { signOutAndRedirect } from '@/lib/client/csrf-headers';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/borrower', icon: <LayoutDashboard className="w-4 h-4" /> },
  { label: 'Apply for Loan', href: '/borrower/apply', icon: <FilePlus className="w-4 h-4" />, badge: 'Instant' },
  { label: 'My Applications', href: '/borrower/applications', icon: <Files className="w-4 h-4" /> },
  { label: 'Loan Offers', href: '/borrower/offers', icon: <Award className="w-4 h-4" /> },
  { label: 'Loan Agreements', href: '/borrower/agreements', icon: <FileCheck2 className="w-4 h-4" /> },
  { label: 'Active Loans', href: '/borrower/loans', icon: <Wallet className="w-4 h-4" /> },
  { label: 'Repayments & EMI', href: '/borrower/repayments', icon: <Receipt className="w-4 h-4" /> },
  { label: 'Profile & KYC', href: '/borrower/profile', icon: <UserCheck className="w-4 h-4" /> },
  { label: 'Eligibility Check', href: '/borrower/eligibility', icon: <CheckCircle className="w-4 h-4" /> },
  { label: 'Document Vault', href: '/borrower/documents', icon: <FolderLock className="w-4 h-4" /> },
  { label: 'Notifications', href: '/borrower/notifications', icon: <Bell className="w-4 h-4" /> },
  { label: 'Support & Grievances', href: '/borrower/support', icon: <HelpCircle className="w-4 h-4" /> },
  { label: 'Account Settings', href: '/borrower/settings', icon: <Settings className="w-4 h-4" /> },
];

export function BorrowerAppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setMobileMenuOpen(false);
    await signOutAndRedirect('/login');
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
          <Link href="/borrower" className="flex items-center gap-2">
            <BankscartLogo variant="full" size="md" />
            <span className="hidden sm:inline-block text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300">
              Borrower Portal
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden lg:flex items-center gap-1.5 text-xs text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-md border border-amber-200/80 dark:border-amber-900/60 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            Model A — Zero Pooling Architecture
          </span>

          <Link
            href="/borrower/notifications"
            className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifications > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white dark:ring-[#111827]" />
            )}
          </Link>

          <Link
            href="/borrower/apply"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-xs"
          >
            <FilePlus className="w-3.5 h-3.5" />
            Apply for Loan
          </Link>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>

      {/* Main Container: Sidebar + Content */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#111827]/70 p-4 space-y-6">
          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 block mb-2">
              Lending Journey
            </span>
            {NAV_ITEMS.slice(0, 7).map((item) => {
              const isActive = pathname === item.href || (item.href !== '/borrower' && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </div>
                  {item.badge && !isActive && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-sm bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 block mb-2">
              Identity & Compliance
            </span>
            {NAV_ITEMS.slice(7, 10).map((item) => {
              const isActive = pathname === item.href || (item.href !== '/borrower' && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 block mb-2">
              Account & Support
            </span>
            {NAV_ITEMS.slice(10).map((item) => {
              const isActive = pathname === item.href || (item.href !== '/borrower' && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="mt-auto pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] font-bold text-slate-900 dark:text-white block">RBI NBFC-P2P Notice</span>
              <span className="text-[10px] text-slate-500 block mt-1 leading-snug">
                P2P loans carry no guarantee of return. All credit decisions made independently by individual lenders.
              </span>
            </div>
          </div>
        </aside>

        {/* Mobile Slide-Out Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative w-72 bg-white dark:bg-[#111827] h-full shadow-2xl p-5 overflow-y-auto space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                <BankscartLogo variant="full" size="sm" />
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                {NAV_ITEMS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </Link>
                ))}
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-t border-slate-200 dark:border-slate-800 pt-4 disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-8 min-w-0 pb-20 md:pb-8">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center px-2 text-center"
      >
        <Link
          href="/borrower"
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold ${
            pathname === '/borrower' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="w-4 h-4" />
          <span>Home</span>
        </Link>
        <Link
          href="/borrower/apply"
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold ${
            pathname === '/borrower/apply' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <FilePlus className="w-4 h-4" />
          <span>Apply</span>
        </Link>
        <Link
          href="/borrower/applications"
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold ${
            pathname?.startsWith('/borrower/applications') ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <Files className="w-4 h-4" />
          <span>Apps</span>
        </Link>
        <Link
          href="/borrower/repayments"
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold ${
            pathname === '/borrower/repayments' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <Receipt className="w-4 h-4" />
          <span>EMIs</span>
        </Link>
        <Link
          href="/borrower/profile"
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold ${
            pathname === '/borrower/profile' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>Profile</span>
        </Link>
      </nav>
    </div>
  );
}
