'use client';

// =============================================================================
// Bankscart staff console shell — Phase 66: built on the shared PortalShell.
// Navigation is grouped by the work being done and still filtered by the
// server-verified permissions from /api/v1/admin/me (unchanged).
// =============================================================================

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  Scale,
  BookOpen,
  Receipt,
  AlertTriangle,
  MessageSquareWarning,
  Lock,
  History,
  FolderLock,
  BarChart3,
  KeyRound,
  Settings,
} from 'lucide-react';
import { PortalShell, PortalNavGroup, PortalNavItem } from '@/components/layout/PortalShell';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode } from '@/lib/ui/format';
import { getAdminCsrfHeaders } from './AdminComponents';

type AdminNavItem = PortalNavItem & { permission: string };

const NAV: { label?: string; items: AdminNavItem[] }[] = [
  { items: [{ label: 'Overview', href: '/admin', permission: 'VIEW_EXECUTIVE_OVERVIEW', icon: <LayoutDashboard />, exact: true }] },
  {
    label: 'People',
    items: [
      { label: 'Borrowers', href: '/admin/borrowers', permission: 'VIEW_BORROWERS', icon: <Users /> },
      { label: 'Lenders', href: '/admin/lenders', permission: 'VIEW_LENDERS', icon: <Briefcase /> },
      { label: 'Identity checks (KYC)', href: '/admin/kyc', permission: 'VIEW_KYC_QUEUE', icon: <UserCheck /> },
    ],
  },
  {
    label: 'Loans',
    items: [
      { label: 'Underwriting', href: '/admin/underwriting', permission: 'VIEW_UNDERWRITING_QUEUE', icon: <FileSearch /> },
      { label: 'Marketplace', href: '/admin/marketplace', permission: 'VIEW_MARKETPLACE_OVERSIGHT', icon: <Store /> },
      { label: 'Lender commitments', href: '/admin/commitments', permission: 'VIEW_MARKETPLACE_OVERSIGHT', icon: <CheckSquare /> },
      { label: 'Loan operations', href: '/admin/loans', permission: 'VIEW_LOAN_OPERATIONS', icon: <Layers /> },
      { label: 'Agreements', href: '/admin/agreements', permission: 'VIEW_LOAN_OPERATIONS', icon: <FileSignature /> },
    ],
  },
  {
    label: 'Money',
    items: [
      { label: 'Ready to disburse', href: '/admin/disbursement-readiness', permission: 'VIEW_LOAN_OPERATIONS', icon: <ShieldCheck /> },
      { label: 'Disbursement desk', href: '/admin/disbursements', permission: 'VIEW_LOAN_OPERATIONS', icon: <Banknote /> },
      { label: 'Escrow reconciliation', href: '/admin/reconciliation', permission: 'VIEW_LOAN_OPERATIONS', icon: <Scale /> },
      { label: 'Ledger and controls', href: '/admin/ledger', permission: 'VIEW_AUDIT_LOGS', icon: <BookOpen /> },
      { label: 'Repayments', href: '/admin/servicing', permission: 'VIEW_SERVICING_OVERSIGHT', icon: <Receipt /> },
      { label: 'Overdue and collections', href: '/admin/delinquency', permission: 'VIEW_DELINQUENCY_COLLECTIONS', icon: <AlertTriangle /> },
    ],
  },
  {
    label: 'Compliance',
    items: [
      { label: 'Complaints', href: '/admin/grievances', permission: 'VIEW_GRIEVANCES', icon: <MessageSquareWarning /> },
      { label: 'Compliance centre', href: '/admin/compliance', permission: 'VIEW_COMPLIANCE_CENTRE', icon: <Scale /> },
      { label: 'Privacy and retention', href: '/admin/privacy', permission: 'VIEW_PRIVACY_GOVERNANCE', icon: <Lock /> },
      { label: 'Audit log', href: '/admin/audit-logs', permission: 'VIEW_AUDIT_LOGS', icon: <History /> },
      { label: 'Documents', href: '/admin/documents', permission: 'VIEW_DOCUMENT_VAULT', icon: <FolderLock /> },
      { label: 'Reports', href: '/admin/analytics', permission: 'VIEW_REPORTS_ANALYTICS', icon: <BarChart3 /> },
    ],
  },
  {
    label: 'Settings',
    items: [
      { label: 'Staff and access', href: '/admin/staff', permission: 'VIEW_STAFF_DIRECTORY', icon: <KeyRound /> },
      { label: 'System settings', href: '/admin/settings', permission: 'VIEW_SYSTEM_CONFIG', icon: <Settings /> },
    ],
  },
];

export default function AdminAppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [staffCtx, setStaffCtx] = useState<{
    role: string;
    roleLabel: string;
    readOnly: boolean;
    permissions: string[];
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || `Access denied (HTTP ${res.status})`);
        }
        setStaffCtx(json.staff);
      })
      .catch((err) => setAuthError(friendlyErrorMessage(err, "You don't have access to the staff console.")))
      .finally(() => setLoadingAuth(false));
  }, []);

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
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

  const groups: PortalNavGroup[] = staffCtx
    ? NAV.map((g) => ({ label: g.label, items: g.items.filter((i) => staffCtx.permissions.includes(i.permission)) })).filter((g) => g.items.length > 0)
    : [];

  const roleText = staffCtx ? `${staffCtx.roleLabel || humanizeCode(staffCtx.role)}${staffCtx.readOnly ? ' · read-only' : ''}` : undefined;

  return (
    <PortalShell
      portalLabel="Staff console"
      homeHref="/admin"
      groups={groups}
      userLabel={roleText}
      signingOut={signingOut}
      onSignOut={handleLogout}
    >
      {loadingAuth ? (
        <p className="p-2 text-sm text-ink-muted" role="status">Checking your access…</p>
      ) : authError ? (
        <div className="max-w-xl space-y-2 rounded-xl border border-debit/30 bg-debit-soft p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-debit">
            <Lock className="h-4 w-4" aria-hidden="true" />
            You can&apos;t open the staff console
          </p>
          <p className="text-sm text-ink-soft">{authError}</p>
          <Link href="/login" className="inline-block pt-1 text-sm font-semibold text-brand-700 underline underline-offset-2">
            Sign in with a staff account
          </Link>
        </div>
      ) : (
        children
      )}
    </PortalShell>
  );
}
