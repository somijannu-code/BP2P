'use client';

import React from 'react';
import {
  LayoutDashboard,
  Layers,
  FileText,
  CreditCard,
  UserCheck,
  Building,
  ShieldAlert,
  HelpCircle,
  TrendingUp,
  FolderOpen,
  PieChart,
  Sliders,
  DollarSign,
  Activity,
  CheckSquare,
  Search,
  Scale,
  Calendar,
  Lock,
  ShieldCheck
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';

interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string;
}

interface RoleSidebarProps {
  effectiveRole: string;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isOpen: boolean;
  onClose: () => void;
  onSelectRole?: (role: 'LENDER' | 'BORROWER' | 'ADMIN' | 'PUBLIC') => void;
}

export function RoleSidebar({
  effectiveRole,
  activeTab,
  setActiveTab,
  isOpen,
  onClose,
  onSelectRole,
}: RoleSidebarProps) {
  const getNavItems = (): { section: string; items: NavItem[] }[] => {
    if (effectiveRole === 'PUBLIC') {
      return [
        {
          section: 'Platform Discovery',
          items: [
            { id: 'public_overview', label: 'Platform Overview', icon: <Building className="w-4 h-4" /> },
            { id: 'onboarding_flow', label: 'Customer Onboarding', icon: <UserCheck className="w-4 h-4" />, badge: 'Register / Login' },
            { id: 'how_it_works', label: 'How P2P Lending Works', icon: <Layers className="w-4 h-4" /> },
            { id: 'regulatory', label: 'Regulatory Standing', icon: <Scale className="w-4 h-4" />, badge: 'RBI 2025' },
            { id: 'fees', label: 'Fees & Charges', icon: <DollarSign className="w-4 h-4" /> },
            { id: 'faq', label: 'Frequently Asked Questions', icon: <HelpCircle className="w-4 h-4" /> },
          ],
        },
      ];
    }

    if (effectiveRole === 'BORROWER') {
      return [
        {
          section: 'Borrower Portal',
          items: [
            { id: 'borrower_overview', label: 'Borrower Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
            { id: 'underwriting', label: 'Financial Profile & UW', icon: <Sliders className="w-4 h-4" />, badge: 'Phase 19' },
            { id: 'apply_loan', label: 'Apply for Loan', icon: <CreditCard className="w-4 h-4" />, badge: 'Max ₹10L' },
            { id: 'repayments', label: 'Repayments & Amortization', icon: <Calendar className="w-4 h-4" /> },
            { id: 'borrower_onboarding', label: 'KYC & Verification', icon: <UserCheck className="w-4 h-4" /> },
          ],
        },
      ];
    }

    if (effectiveRole === 'LENDER') {
      return [
        {
          section: 'Lender / Investor Portal',
          items: [
            { id: 'dashboard', label: 'Portfolio Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
            { id: 'marketplace', label: 'Manual P2P Marketplace', icon: <Layers className="w-4 h-4" />, badge: 'Model A' },
            { id: 'servicing', label: 'Servicing & Returns', icon: <TrendingUp className="w-4 h-4" /> },
            { id: 'lender_onboarding', label: 'Investor KYC & CA Cert', icon: <UserCheck className="w-4 h-4" /> },
          ],
        },
      ];
    }

    // Operations & Compliance (ADMIN)
    return [
      {
        section: 'Core Operations',
        items: [
          { id: 'operations', label: 'Operations Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'loan_formation_queue', label: 'Formation Readiness Desk', icon: <ShieldCheck className="w-4 h-4" />, badge: 'Phase 23' },
          { id: 'underwriting_review', label: 'Underwriting Review Desk', icon: <CheckSquare className="w-4 h-4" />, badge: 'Maker-Checker' },
          { id: 'loan_requests_queue', label: 'Loan Requests Queue', icon: <FileText className="w-4 h-4" />, badge: 'Phase 20' },
          { id: 'analytics', label: 'Platform Analytics', icon: <TrendingUp className="w-4 h-4" /> },
          { id: 'origination', label: 'Origination & Underwriting', icon: <CheckSquare className="w-4 h-4" />, badge: 'Maker' },
          { id: 'servicing_ops', label: 'Loan Servicing', icon: <CreditCard className="w-4 h-4" /> },
          { id: 'collections', label: 'Delinquency & Collections', icon: <ShieldAlert className="w-4 h-4" /> },
          { id: 'settlement_noc', label: 'Settlements & NOC', icon: <FileText className="w-4 h-4" />, badge: 'Dual-Control' },
          { id: 'reconciliation', label: '5-Way Escrow Reconcile', icon: <Scale className="w-4 h-4" /> },
        ],
      },
      {
        section: 'Governance & Safety',
        items: [
          { id: 'compliance', label: 'Compliance & AML Cockpit', icon: <Scale className="w-4 h-4" /> },
          { id: 'integrations', label: 'Integrations & Safety Gates', icon: <Activity className="w-4 h-4" />, badge: 'Sandbox' },
        ],
      },
    ];
  };

  const navSections = getNavItems();

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-xs md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={cn(
          'fixed md:sticky top-16 z-30 h-[calc(100vh-4rem)] w-64 shrink-0 bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 ease-in-out overflow-y-auto',
          isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        )}
      >
        <div className="p-4 space-y-6 flex-1">
          {/* Mobile Sandbox Persona Selector in Drawer */}
          {onSelectRole && (
            <div className="lg:hidden p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                Active Sandbox Persona
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['PUBLIC', 'LENDER', 'BORROWER', 'ADMIN'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onSelectRole(r);
                      onClose();
                    }}
                    className={cn(
                      'px-2 py-2 rounded-lg text-xs font-semibold text-center transition-colors min-h-[36px]',
                      effectiveRole === r
                        ? 'bg-brand-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-600'
                    )}
                  >
                    {r === 'ADMIN' ? 'Operations' : r.charAt(0) + r.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          )}

          {navSections.map((sec, secIdx) => (
            <div key={secIdx} className="space-y-1">
              <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-3 mb-2">
                {sec.section}
              </h4>
              <nav className="space-y-0.5">
                {sec.items.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        onClose();
                      }}
                      className={cn(
                        'w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left',
                        isActive
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      )}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <span className={cn(isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400 dark:text-slate-500')}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </div>
                      {item.badge && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}
        </div>

        {/* Bottom Sandbox Legal Notice in Sidebar */}
        <div className="p-3 m-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          <p className="font-semibold text-slate-800 dark:text-slate-300 mb-0.5">
            Fail-Closed Sandbox
          </p>
          <p className="text-[10px] leading-tight">
            Dual Escrow simulated rails. Real banking movement blocked by execution gates.
          </p>
        </div>
      </aside>
    </>
  );
}
