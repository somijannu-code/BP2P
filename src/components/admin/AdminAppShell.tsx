'use client';

// =============================================================================
// Phase 21 Institutional Admin, Operations & Compliance Portal Shell
// Route Group: /admin/*
// Role-filtered navigation backed by server-verified permissions (/api/v1/admin/me)
// =============================================================================

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  UserCheck,
  FileSearch,
  Store,
  Layers,
  CheckSquare,
  FileSignature,
  ShieldCheck,
  Banknote,
  BookOpen,
  Receipt,
  AlertTriangle,
  MessageSquareWarning,
  Scale,
  History,
  FolderLock,
  BarChart3,
  KeyRound,
  Settings,
  LogOut,
  Menu,
  X,
  Lock,
} from 'lucide-react';
import { getAdminCsrfHeaders } from './AdminComponents';

interface NavItem {
  label: string;
  href: string;
  permission: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Executive Overview', href: '/admin', permission: 'VIEW_EXECUTIVE_OVERVIEW', icon: <LayoutDashboard className="w-4 h-4" /> },
  { label: 'Borrowers', href: '/admin/borrowers', permission: 'VIEW_BORROWERS', icon: <Users className="w-4 h-4" /> },
  { label: 'Lenders', href: '/admin/lenders', permission: 'VIEW_LENDERS', icon: <Briefcase className="w-4 h-4" /> },
  { label: 'KYC Operations', href: '/admin/kyc', permission: 'VIEW_KYC_QUEUE', icon: <UserCheck className="w-4 h-4" /> },
  { label: 'Underwriting', href: '/admin/underwriting', permission: 'VIEW_UNDERWRITING_QUEUE', icon: <FileSearch className="w-4 h-4" /> },
  { label: 'Marketplace Oversight', href: '/admin/marketplace', permission: 'VIEW_MARKETPLACE_OVERSIGHT', icon: <Store className="w-4 h-4" /> },
  { label: 'Loan Operations', href: '/admin/loans', permission: 'VIEW_LOAN_OPERATIONS', icon: <Layers className="w-4 h-4" /> },
  { label: 'Commitments', href: '/admin/commitments', permission: 'VIEW_MARKETPLACE_OVERSIGHT', icon: <CheckSquare className="w-4 h-4" /> },
  { label: 'Agreements', href: '/admin/agreements', permission: 'VIEW_LOAN_OPERATIONS', icon: <FileSignature className="w-4 h-4" /> },
  { label: 'Disbursement Readiness', href: '/admin/disbursement-readiness', permission: 'VIEW_LOAN_OPERATIONS', icon: <ShieldCheck className="w-4 h-4" /> },
  { label: 'Disbursement Desk', href: '/admin/disbursements', permission: 'VIEW_LOAN_OPERATIONS', icon: <Banknote className="w-4 h-4" /> },
  { label: 'Escrow Reconciliation', href: '/admin/reconciliation', permission: 'VIEW_LOAN_OPERATIONS', icon: <Scale className="w-4 h-4" /> },
  { label: 'Ledger & Controls', href: '/admin/ledger', permission: 'VIEW_AUDIT_LOGS', icon: <BookOpen className="w-4 h-4" /> },
  { label: 'Repayment Servicing', href: '/admin/servicing', permission: 'VIEW_SERVICING_OVERSIGHT', icon: <Receipt className="w-4 h-4" /> },
  { label: 'Delinquency & Collections', href: '/admin/delinquency', permission: 'VIEW_DELINQUENCY_COLLECTIONS', icon: <AlertTriangle className="w-4 h-4" /> },
  { label: 'Grievance Management', href: '/admin/grievances', permission: 'VIEW_GRIEVANCES', icon: <MessageSquareWarning className="w-4 h-4" /> },
  { label: 'Compliance Centre', href: '/admin/compliance', permission: 'VIEW_COMPLIANCE_CENTRE', icon: <Scale className="w-4 h-4" /> },
  { label: 'Privacy & Retention', href: '/admin/privacy', permission: 'VIEW_PRIVACY_GOVERNANCE', icon: <Lock className="w-4 h-4" /> },
  { label: 'Audit Logs', href: '/admin/audit-logs', permission: 'VIEW_AUDIT_LOGS', icon: <History className="w-4 h-4" /> },
  { label: 'Document Management', href: '/admin/documents', permission: 'VIEW_DOCUMENT_VAULT', icon: <FolderLock className="w-4 h-4" /> },
  { label: 'Reports & Analytics', href: '/admin/analytics', permission: 'VIEW_REPORTS_ANALYTICS', icon: <BarChart3 className="w-4 h-4" /> },
  { label: 'Staff & Access Control', href: '/admin/staff', permission: 'VIEW_STAFF_DIRECTORY', icon: <KeyRound className="w-4 h-4" /> },
  { label: 'System Configuration', href: '/admin/settings', permission: 'VIEW_SYSTEM_CONFIG', icon: <Settings className="w-4 h-4" /> },
];

export default function AdminAppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [staffCtx, setStaffCtx] = useState<{
    role: string;
    roleLabel: string;
    readOnly: boolean;
    permissions: string[];
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  useEffect(() => {
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || `Access denied (HTTP ${res.status})`);
        }
        setStaffCtx(json.staff);
      })
      .catch((err) => {
        setAuthError(err.message);
      })
      .finally(() => {
        setLoadingAuth(false);
      });
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
      });
    } finally {
      router.push('/login');
    }
  };

  const visibleNav = staffCtx
    ? NAV_ITEMS.filter((n) => staffCtx.permissions.includes(n.permission))
    : [];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-slate-900 text-white border-b border-slate-800">
        <div className="flex items-center gap-2">
          <span className="font-bold text-sm tracking-tight">Bankscart Admin</span>
          {staffCtx && (
            <span className="text-[10px] px-2 py-0.5 rounded-sm bg-indigo-600 font-semibold">{staffCtx.role}</span>
          )}
        </div>
        <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1.5 rounded-lg hover:bg-slate-800">
          {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          sidebarOpen ? 'block' : 'hidden'
        } lg:block w-full lg:w-64 shrink-0 bg-slate-900 text-slate-200 border-r border-slate-800 flex flex-col justify-between`}
      >
        <div className="p-4 space-y-4">
          <div className="hidden lg:block pb-3 border-b border-slate-800">
            <div className="text-sm font-bold text-white tracking-tight">Bankscart Operations</div>
            <div className="text-[11px] text-slate-400">Admin, Operations &amp; Compliance</div>
            {staffCtx && (
              <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] px-2 py-0.5 rounded-sm bg-indigo-600 text-white font-bold">
                  {staffCtx.role}
                </span>
                {staffCtx.readOnly && (
                  <span className="text-[10px] px-2 py-0.5 rounded-sm bg-slate-700 text-slate-200 font-semibold">
                    READ-ONLY
                  </span>
                )}
              </div>
            )}
          </div>

          <nav className="space-y-0.5">
            {visibleNav.map((item) => {
              const active = pathname === item.href || (item.href !== '/admin' && pathname?.startsWith(item.href + '/'));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-rose-950/60 hover:text-rose-200 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl">
        {loadingAuth ? (
          <div className="p-8 text-xs text-slate-500">Verifying administrative session and RBAC permissions...</div>
        ) : authError ? (
          <div className="p-6 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 space-y-2 max-w-xl">
            <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200 font-bold text-sm">
              <Lock className="w-4 h-4" />
              Administrative Access Denied
            </div>
            <p className="text-xs text-rose-700 dark:text-rose-300">{authError}</p>
            <div className="pt-2">
              <Link href="/login" className="text-xs font-semibold text-indigo-600 hover:underline">
                Return to Sign In →
              </Link>
            </div>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
